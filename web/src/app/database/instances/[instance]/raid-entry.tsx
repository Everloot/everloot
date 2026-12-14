import Link from "@/components/Link";
import { Card, SectionHeading } from "@/components/ui";
import { ENTRY_UNVERIFIED, NO_ATTUNEMENT, RAID_LAUNCH_SOURCE, RAID_OVERVIEW_SOURCE, RAID_PREP, type ForeverRaid } from "@/lib/forever-raids";

const link = "underline decoration-edge underline-offset-4 hover:decoration-fg";

/** Blizzard's entry facts for a December 9 raid with no attunement chain, each labelled as Blizzard's word. */
export default function RaidEntry({ raid }: { raid: ForeverRaid }) {
  const rows = [
    ["Level", raid.level],
    ["Raid size", `${raid.players} players`],
    ["Location", raid.location],
    ["Attunement", <>{NO_ATTUNEMENT} <span className="text-meta text-muted">{ENTRY_UNVERIFIED}</span></>],
    ["Reset", <>Weekly, at the same time as every raid in your region (Blizzard’s current plan). <Link href={RAID_PREP} className={link}>Reset times</Link></>],
  ] as const;
  return (
    <section id="entry" aria-labelledby="entry-title" className="scroll-mt-20">
      <Card>
        <SectionHeading id="entry-title" size="data">Entry requirements</SectionHeading>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-fg-2">{label}</dt>
              <dd className="text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-meta"><a href={RAID_LAUNCH_SOURCE} className={link}>Blizzard’s launch article</a> · <a href={RAID_OVERVIEW_SOURCE} className={link}>Blizzard’s raid overview</a></p>
      </Card>
    </section>
  );
}
