import type { Metadata } from "next";
import type { GuildFaction, GuildProgress } from "@kb/guilds";
import { Card } from "@/components/ui";
import { factionLabel, guildIndexingOn } from "@/lib/guilds";
import { utcDay } from "@/lib/time";

export const link = "text-fg underline decoration-edge underline-offset-4 hover:decoration-fg";
export const number = (n: number) => n.toLocaleString("en-US");
/** The day of an ISO time, the only part a guild page shows. */
export const day = (iso: string | null) => utcDay(iso) ?? "";

/** An address segment decoded, or null when it is not valid percent-encoding (the page is then a 404, not a 500). */
export function decodeSlug(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** Guild pages stay out of search engines until EVERLOOT_GUILDS_INDEX=1; a search result page always does. */
export function guildRobots(alwaysNoindex = false): Metadata["robots"] {
  return alwaysNoindex || !guildIndexingOn() ? { index: false, follow: false } : { index: true, follow: true };
}

/** The faction as a word with its mark: a solid dot for the Alliance, a dashed ring for the Horde, as the rankings draw them. */
export function FactionMark({ faction }: { faction: GuildFaction | null }) {
  const label = factionLabel(faction);
  if (!label) return <span className="text-muted">Not known yet</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-fg-2">
      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${faction === "horde" ? "border border-dashed border-fg-2" : "bg-fg-2"}`} />
      {label}
    </span>
  );
}

/** Bosses killed out of the instance's bosses, with a thin bar. The numbers carry it; the bar is decoration. */
export function Progress({ killed, bosses, className = "" }: { killed: number; bosses: number; className?: string }) {
  const share = bosses > 0 ? Math.min(1, killed / bosses) : 0;
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <span className="font-mono tabular-nums text-fg">{killed}/{bosses}</span>
      <span aria-hidden="true" className="block h-1 w-16 shrink-0 rounded-full bg-line lg:w-24">
        <span className="block h-1 rounded-full bg-accent" style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
    </span>
  );
}

/** A ruleset as a word: "forever" reads "Forever". */
export const rulesetLabel = (ruleset: string) => ruleset.charAt(0).toUpperCase() + ruleset.slice(1).replace(/-/g, " ");

/** One mark per boss in encounter order, filled when the guild killed it; the words are for screen readers and the tooltip. */
export function BossStrip({ list }: { list: readonly { encounterId: number; name: string; killed: boolean; killedAt: string | null }[] }) {
  return (
    <ol className="inline-flex gap-0.5" aria-label="Bosses">
      {list.map((b) => {
        const said = `${b.name}: ${b.killed ? `killed${b.killedAt ? ` ${day(b.killedAt)}` : ""}` : "not yet"}`;
        return (
          <li key={b.encounterId} title={said}>
            <span className="sr-only">{said}</span>
            <span aria-hidden="true" className={`block h-3 w-2 rounded-sm ${b.killed ? "bg-accent" : "bg-line"}`} />
          </li>
        );
      })}
    </ol>
  );
}

/** Who reported a kill, in words. */
export const sourceLabel = (source: "members" | "officers" | null) => (source === "members" ? "Members" : source === "officers" ? "Officers" : "");

/**
 * How many are in the guild, said as what it is: the officers' count when they published one, else the officers'
 * roster, else the characters seen. Null with none of them.
 */
export function memberCountLine(board: { memberCount: number | null; roster: readonly unknown[] } | null, listed: number): string | null {
  if (board?.memberCount) return `${number(board.memberCount)} ${board.memberCount === 1 ? "member" : "members"}`;
  if (board?.roster.length) return `${number(board.roster.length)} on the officers' roster`;
  return listed ? `${number(listed)} ${listed === 1 ? "character" : "characters"} seen` : null;
}

/** One instance: bosses killed out of its bosses, then each boss with the day it fell and who reported it; unkilled bosses muted. */
export function InstanceCard({ progress, headingLevel = 3 }: { progress: GuildProgress; headingLevel?: 3 | 4 }) {
  const id = `instance-${progress.instanceMapId}`;
  const Heading = headingLevel === 3 ? "h3" : "h4";
  return (
    <Card as="section" padding="none" aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-4 sm:px-6 sm:pt-5">
        <Heading id={id} className="text-h2-sm text-fg">{progress.instanceName}</Heading>
        <Progress killed={progress.killed} bosses={progress.bosses} />
      </div>
      <ol className="mt-3 border-t border-line">
        {progress.list.map((b) => (
          <li key={b.encounterId} className={`flex min-h-row items-center gap-3 border-b border-line px-4 text-cell last:border-b-0 sm:px-6 ${b.killed ? "text-fg" : "text-muted"}`}>
            <span className="min-w-0 flex-1 truncate">{b.name}</span>
            {b.killed && <span className="shrink-0 text-cell-2 text-fg-2">{b.killedAt ? day(b.killedAt) : ""}{b.killedAt && b.source ? " · " : ""}{sourceLabel(b.source)}</span>}
            {!b.killed && <span className="shrink-0 text-cell-2">Not yet</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
