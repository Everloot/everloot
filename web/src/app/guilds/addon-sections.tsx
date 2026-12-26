import Link from "@/components/Link";
import { DataTable, SectionHeading, type Column } from "@/components/ui";
import type { GuildMember, GuildPageData } from "@/lib/guilds";
import { realmLabel } from "@/lib/realms";
import { className, classText } from "@/app/players/player-view";
import { link, number } from "./parts";
import { utcDay } from "@/lib/time";

/**
 * What Everloot's addon knows of a guild, shown after Blizzard's sections on the one guild page (the armory page, or
 * the shell for a guild only the addon knows): the kills members reported as one line, the characters seen, and the
 * officers' loot and attendance. Progression is not here: the linked-character rule is the only progression shown.
 */

const none = <span className="text-muted">–</span>;

function memberColumns(withAlts: boolean): Column<GuildMember>[] {
  return [
    { key: "name", header: "Name", cell: (m) => (m.path ? <Link href={m.path} className={`${link} font-medium ${classText(m.class)}`}>{m.name}</Link> : <span className={`font-medium ${classText(m.class)}`}>{m.name}</span>) },
    { key: "class", header: "Class", nowrap: true, cell: (m) => <span className={classText(m.class)}>{className(m.class)}</span> },
    { key: "level", header: "Level", numeric: true, cell: (m) => m.level },
    { key: "rank", header: "Rank", cell: (m) => m.rank ?? none },
    { key: "seen", header: "Last seen", numeric: true, cell: (m) => (m.lastSeen ? <span className="font-mono tabular-nums">{utcDay(m.lastSeen)}</span> : none) },
    ...(withAlts ? [{
      key: "alts", header: "Alts",
      cell: (m: GuildMember) => (m.alts.length
        ? <span className="flex flex-wrap gap-x-2">{m.alts.map((a) => <Link key={a.path} href={a.path} className={`${link} ${classText(a.class)}`}>{a.name} ({a.level})</Link>)}</span>
        : none),
    }] : []),
  ];
}

const memberMeta = (m: GuildMember) => [`${m.level} ${className(m.class)}`, m.rank, m.lastSeen ? `seen ${utcDay(m.lastSeen)}` : null].filter(Boolean).join(" · ");

/** "Seen by the addon: 3 kills reported by members." The members' agreed kills; officers' kills carry no day and are left out. */
export function reportedKillsLine(kills: number): string {
  return kills > 0 ? `Seen by the addon: ${number(kills)} ${kills === 1 ? "kill" : "kills"} reported by members.` : "No kill reported by members yet.";
}

export default function AddonSections({ addon }: { addon: GuildPageData }) {
  const { page, board, members, namesWithheld } = addon;
  const officerRoster = (board?.roster.length ?? 0) > 0;
  return (
    <section data-addon-sections aria-labelledby="addon" className="space-y-4">
      <SectionHeading id="addon" note={`From Everloot addon uploads on ${realmLabel(page.summary.realm)}, not from Blizzard.`}>From the Everloot addon</SectionHeading>
      <p data-addon-kills className="text-sm text-fg-2">{reportedKillsLine(page.activity.length)}</p>

      <div className="space-y-2">
        <h3 id="addon-members" className="text-cell font-medium text-fg">Characters seen</h3>
        {board && namesWithheld && <p className="text-sm text-fg-2">The officers&apos; roster is withheld while hidden characters cannot be checked.</p>}
        {members.length === 0
          ? <p className="text-sm text-fg-2">No character has been seen in this guild yet.</p>
          : <>
              <p className="text-meta text-muted">{`${number(members.length)} seen by the addon${officerRoster ? ", with ranks from the officers' roster" : ""}. Not Blizzard's roster.`}</p>
              <DataTable dense caption="Characters the addon saw in this guild" columns={memberColumns(members.some((m) => m.alts.length > 0))} rows={members} rowKey={(m) => `${m.realm}/${m.name}`} meta={memberMeta} />
            </>}
      </div>

      {board && (board.loot.length > 0 || board.present.length > 0) && (
        <div className="space-y-2">
          <h3 id="addon-loot" className="text-cell font-medium text-fg">Loot and attendance</h3>
          <p className="text-meta text-muted">Published by the guild&apos;s officers.</p>
          {board.loot.length > 0 && (
            <ul className="space-y-1 text-cell text-fg-2">
              {board.loot.map((l) => <li key={`${l.itemId}/${l.recipient}/${l.sourceBoss}`}><Link href={`/database/items/${l.itemId}`} className={link}>Item {l.itemId}</Link> to {l.recipient}, from {l.sourceBoss}</li>)}
            </ul>
          )}
          {board.present.length > 0 && <p className="text-cell text-fg-2">Present at the last raid: {board.present.join(", ")}.</p>}
        </div>
      )}
    </section>
  );
}
