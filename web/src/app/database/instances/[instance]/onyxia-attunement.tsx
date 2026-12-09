import Link from "@/components/Link";
import { Card, Disclosure, SectionHeading } from "@/components/ui";
import { mapHref } from "@/lib/map-view";
import { DRAKEFIRE_AMULET_PATH, ONYXIA_ATTUNEMENT_FACTIONS, ONYXIA_ATTUNEMENT_SOURCE, ONYXIA_RAID_LEVEL, ONYXIA_RAID_SIZE, ONYXIA_ROUTES, ONYXIA_ROUTE_SOURCE, UPPER_SPIRE_KEY_PATH } from "@/lib/onyxia-attunement";

const link = "underline decoration-edge underline-offset-4 hover:decoration-fg";

export default function OnyxiaAttunement() {
  return (
    <section id="attunement" aria-labelledby="attunement-title" className="scroll-mt-20">
      <Card padding="none">
        <div className="border-b border-line p-4 sm:p-6">
          <SectionHeading id="attunement-title" size="data">Onyxia attunement</SectionHeading>
          <p className="text-base text-fg">
            Every raider must carry the <Link href={DRAKEFIRE_AMULET_PATH} className={link}>Drakefire Amulet</Link> in their bags. It can stay unequipped.
          </p>
          <p className="mt-2 text-sm text-fg-2">Level {ONYXIA_RAID_LEVEL} · {ONYXIA_RAID_SIZE} players · Dustwallow Marsh</p>
        </div>
        <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
          {ONYXIA_ATTUNEMENT_FACTIONS.map((faction) => {
            const { start, steps } = ONYXIA_ROUTES[faction];
            const anchor = `attunement-${faction.toLowerCase()}`;
            return (
              <section key={faction} id={anchor} aria-labelledby={`${anchor}-title`} className="min-w-0 scroll-mt-20 space-y-3 p-4 sm:p-6">
                <SectionHeading as="h3" id={`${anchor}-title`} size="data">
                  <span className={faction === "Alliance" ? "text-faction-alliance" : "text-faction-horde"}>{faction}</span>
                </SectionHeading>
                <p className="text-sm text-fg-2">
                  At level {start.minLevel}, take <strong className="text-fg">{start.quest}</strong> from {start.giver} in {start.place}.
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta">
                  <Link href={mapHref(start.position)} prefetch={false} className="btn">Map · {start.position.x}, {start.position.y}</Link>
                  <a href={start.source} className={link}>Starter level and coordinates</a>
                </div>
                <Disclosure summary={`${faction} quest route`}>
                  <ol className="list-decimal space-y-2 pl-5 text-sm marker:font-mono marker:text-muted">
                    {steps.map(({ quest, detail, href }) => (
                      <li key={quest}><strong className="text-fg">{href ? <Link href={href} className={link}>{quest}</Link> : quest}</strong>. {detail}</li>
                    ))}
                  </ol>
                </Disclosure>
              </section>
            );
          })}
        </div>
        <div className="space-y-1 border-t border-line px-4 py-3 text-sm text-fg-2 sm:px-6">
          <p>
            Open <code>/everloot</code> in game and choose Attunements → Onyxia’s Lair to see your quest progress.
            Select a step and choose Set waypoint when a map pin is available. <Link href="/addon" className={link}>Get the addon</Link>
          </p>
          <p>For the final run, bring someone with the <Link href={UPPER_SPIRE_KEY_PATH} className={link}>Seal of Ascension</Link> to open Upper Blackrock Spire.</p>
          <p className="text-meta"><a href={ONYXIA_ATTUNEMENT_SOURCE} className={link}>Blizzard’s launch guide</a> · <a href={ONYXIA_ROUTE_SOURCE} className={link}>Forever quest walkthrough</a></p>
        </div>
      </Card>
    </section>
  );
}
