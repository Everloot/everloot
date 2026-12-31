"use client";

import Link from "@/components/Link";
import { useEffect, useState, type ReactNode } from "react";
import DataTable, { type Column } from "@/components/ui/DataTable";
import type { PeopleSearch, PersonGroup, PersonResult } from "@/lib/people-search-types";
import { useWide } from "@/lib/use-wide";
import { guildNamePrefix } from "@kb/guild-identity";

const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
// Above the Blizzard lookup's 4 s answer (lib/armory-lookup.ts) plus the stored search, so a found character arrives.
export const PEOPLE_PAGE_TIMEOUT_MS = 6000;

type Counts = Partial<Record<"characters" | "guilds", string>>;
const COUNTS_EVENT = "everloot:people-counts";
/** The last answer's counts, for a tab that mounts after it arrived. */
let lastCounts: { q: string; counts: Counts } | null = null;
const countOf = (g: PersonGroup | undefined) => (g && g.total > 0 ? `${g.total.toLocaleString("en-US")}${g.capped ? "+" : ""}` : undefined);

/**
 * The count beside the overview's Characters or Guilds tab: the server draws the tab, the browser asks for the rows
 * (below), so the count arrives with the same answer the groups show, " (2)" as the other tabs write it. Its width
 * is held from the start, so the tabs after it stay where they are.
 */
export function PeopleTabCount({ q, kind }: { q: string; kind: keyof Counts }) {
  const [count, setCount] = useState<string | undefined>(() => (lastCounts?.q === q ? lastCounts.counts[kind] : undefined));
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ q: string; counts: Counts }>).detail; if (d.q === q) setCount(d.counts[kind]); };
    window.addEventListener(COUNTS_EVENT, on);
    return () => window.removeEventListener(COUNTS_EVENT, on);
  }, [q, kind]);
  return <span className="ml-1 inline-block min-w-[5ch] text-left tabular-nums text-muted">{count && ` (${count})`}</span>;
}

/** Rows each group shows before "Show more": enough to recognise a name, few enough for the item groups to follow. */
const COLLAPSED = 3;

/** "characters and guilds", or the one kind the text could name. */
const kindsOf = (characters: boolean, guilds: boolean, joint: "and" | "or") =>
  [characters && "characters", guilds && "guilds"].filter(Boolean).join(` ${joint} `);

type Answer = Partial<PeopleSearch> & { failed?: true };

/**
 * The Characters and Guilds groups of the /search overview, above the item groups. The page's HTML is kept by the CDN
 * for minutes, and a hidden name must leave search at once, so these rows are asked for from the browser (GET
 * /search/people, never stored) instead of being drawn into that HTML. Their space is held while the answer is out, so
 * the groups below stay put when names arrive; with no name, or no answer, the space closes to one line that says
 * which. `empty` (the page's "nothing matches" text, on a page with no database match) shows only when there are no
 * names, never first and then replaced. `unasked` takes its place where the names could not be asked for: after a failed
 * or partial lookup, and in the page's own HTML for a browser without JavaScript. `characters` and `guilds` say which kinds the text could name.
 */
export default function PeopleResults({ q, characters = true, guilds = true, empty, unasked }: { q: string; characters?: boolean; guilds?: boolean; empty?: ReactNode; unasked?: ReactNode }) {
  const [found, setFound] = useState<Answer | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    let current = true;
    const settle = (body: Answer) => {
      if (!current) return;
      setFound(body);
      const counts: Counts = { characters: countOf(body.characters), guilds: countOf(body.guilds) };
      lastCounts = { q, counts };
      window.dispatchEvent(new CustomEvent(COUNTS_EVENT, { detail: lastCounts }));
    };
    // A slow answer counts as a failed one, so the page is not held back for long.
    const limit = setTimeout(() => ctrl.abort(), PEOPLE_PAGE_TIMEOUT_MS);
    setFound(null);
    // lookup=1: a full name nobody stored may be read from Blizzard now (search/people/route.ts); never asked as one types.
    fetch(`/search/people?q=${encodeURIComponent(q)}&lookup=1`, { signal: ctrl.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: Partial<PeopleSearch> | null) => settle(body ?? { failed: true }), () => settle({ failed: true }))
      .finally(() => clearTimeout(limit));
    return () => { current = false; clearTimeout(limit); ctrl.abort(); };
  }, [q]);

  const groups = [
    { type: "character", heading: "Characters", group: found?.characters, more: `/players?q=${encodeURIComponent(q)}`, where: "Find a player" },
    // The guild search on Rankings runs only text its rule takes (guildNamePrefix); for other text there is no link.
    { type: "guild", heading: "Guilds", group: found?.guilds, more: guildNamePrefix(q) ? `/rankings?guild=${encodeURIComponent(q.trim())}#guilds` : null, where: "Guilds" },
  ].filter((g): g is Shown => Boolean(g.group?.results?.length));
  const loading = found === null, some = groups.length > 0;
  const failed = Boolean(found?.failed || found?.incomplete);
  const kinds = kindsOf(characters, guilds, "and");
  const status = loading ? `Looking for ${kinds}`
    : failed ? (some ? "Some characters or guilds may be missing. Try again in a minute." : `${kinds[0].toUpperCase()}${kinds.slice(1)} could not be looked up right now. Try again in a minute.`)
    : some ? `Found ${groups.map((g) => `${g.group.total}${g.group.capped ? "+" : ""} ${g.group.total === 1 ? g.type : `${g.type}s`}`).join(" and ")}`
    // The page's own text says nothing matched; a second line would only repeat it.
    : empty ? "" : `No ${kindsOf(characters, guilds, "or")} match “${q}”.`;
  // Held only where groups follow. Without JavaScript no name can arrive, so nothing says it is looking for one.
  const held = !empty && (loading || some);
  return (
    <>
      <div className={`[@media(scripting:none)]:hidden ${held ? "min-h-64 sm:min-h-52" : ""} ${empty && !some ? "" : "mb-6"}`}>
        {/* One line from first to last, so a screen reader hears each change. */}
        <p role="status" className={some && !failed ? "sr-only" : `break-words text-cell text-fg-2 ${empty && status ? "py-4" : some ? "mb-2" : ""}`}>{status}</p>
        {some && (
          <div className={`grid gap-x-8 gap-y-4 ${groups.length > 1 ? "sm:grid-cols-2" : ""}`}>
            {groups.map((g) => <PeopleGroup key={g.type} {...g} q={q} paired={groups.length > 1} />)}
          </div>
        )}
      </div>
      {!loading && !some && (failed ? unasked : empty)}
      {unasked && <noscript>{unasked}</noscript>}
    </>
  );
}

interface Shown { type: string; heading: string; group: PersonGroup; more: string | null; where: string }

/** One group: its first rows, and a button for the rest of them. Two groups on a phone start at one row each. */
function PeopleGroup({ type, heading, group, more, where, q, paired }: Shown & { q: string; paired: boolean }) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const first = paired && !wide ? 1 : COLLAPSED;
  const rest = group.results.length - first;
  const columns: Column<PersonResult>[] = [
    { key: "name", header: "Name", cell: (r) => <Link href={r.href} className={link}>{r.label}</Link> },
    { key: "about", header: "About", cell: (r) => <span className="line-clamp-1 text-fg-2">{r.meta}</span> },
  ];
  // The same heading row as the database groups below (app/search/page.tsx): the group's name and its count.
  return (
    <section id={`results-${type}`} aria-labelledby={`results-${type}-heading`} className="min-w-0 scroll-mt-20">
      <div className="mb-1 flex items-baseline justify-between gap-4">
        <h2 id={`results-${type}-heading`} className="text-h2-sm font-semibold text-fg sm:text-h2">{heading} <span className="font-normal text-muted tabular-nums">({group.capped ? `${group.total}+` : group.total})</span></h2>
        {rest > 0 && (
          <button type="button" aria-expanded={open} aria-controls={`results-${type}-rows`} onClick={() => setOpen(!open)} className={`-my-3 min-h-11 shrink-0 text-cell ${link}`}>
            {open ? "Show fewer" : `Show ${rest} more`}<span className="sr-only"> {heading.toLowerCase()}</span>
          </button>
        )}
      </div>
      <div id={`results-${type}-rows`}>
        <DataTable
          dense
          caption={`${heading} matching ${q}`}
          columns={columns}
          rows={open ? group.results : group.results.slice(0, first)}
          rowKey={(r) => r.href}
          meta={(r) => r.meta}
          footer={more && (open || rest <= 0) && group.total > group.results.length ? <Link href={more} className={link}>More on {where}</Link> : undefined}
        />
      </div>
    </section>
  );
}
