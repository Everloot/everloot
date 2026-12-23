import Link from "@/components/Link";
import { Facts, SectionHeading } from "@/components/ui";
import { Equipment, ProfileDetailsView, readTimes } from "@/app/armory/profile";
import { ArmoryCredit, day, link, newest } from "@/app/armory/parts";
import { armoryCharacterPath, metricValue } from "@/lib/armory";
import { numberNotes } from "@/lib/armory-file-levels";
import { shownWithFileLevels, type CharacterArmory } from "@/lib/character-armory";
import type { ItemTip } from "@/lib/game-assets";

/** The heading of Blizzard's part of a character page: the source and the day of the read. */
export const armoryHeading = (fetchedAt: string) => `From Blizzard's API, ${day(fetchedAt) ?? "read time unrecorded"}`;

/**
 * Blizzard's data for a linked character, as its own part of the page: never mixed into the owner's uploads, labelled
 * with its source and the time of the read, and credited once with the newest read. Only the parts the
 * caller allows reach the markup (shownWithFileLevels). Its item level and Gear Score are the armory page's: the same rule over the same levels.
 */
export function ArmoryPart({ armory, tips, planLink }: { armory: CharacterArmory; tips: Map<number, ItemTip>; planLink?: (name: string) => string | undefined }) {
  const { character: c, fromFiles, computed } = shownWithFileLevels(armory.character, armory.shown, (id) => tips.get(id)?.level);
  const notes = Object.values(numberNotes(c, computed)).filter((n) => n !== null);
  const numbers = [
    ...(c.itemLevel !== null ? [{ label: "Item level", value: metricValue("item-level", c.itemLevel), numeric: true }] : []),
    ...(c.gearScore !== null ? [{ label: "Gear Score", value: metricValue("gear-score", c.gearScore), numeric: true }] : []),
    ...(c.honorableKills !== null ? [{ label: "Honorable kills", value: metricValue("honorable-kills", c.honorableKills), numeric: true }] : []),
    ...(c.pvpRank !== null ? [{ label: "PvP rank", value: c.pvpRank, numeric: true }] : []),
  ];
  return (
    <section aria-labelledby="character-armory" data-part="armory" className="space-y-8">
      <div className="space-y-3">
        <SectionHeading id="character-armory">{armoryHeading(c.fetchedAt)}</SectionHeading>
        {numbers.length > 0 && <Facts label="From Blizzard's API" items={numbers} />}
        {notes.map((note) => <p key={note} data-number-note className="text-meta text-fg-2">{note}</p>)}
        <p className="text-sm">
          <Link href={armoryCharacterPath(c.region, c.slug)} className={link}>{c.name} {c.surname} in the armory</Link>
        </p>
        <ArmoryCredit at={newest(readTimes(c))} />
      </div>
      {armory.shown.gear && <Equipment character={c} tips={tips} fromFiles={fromFiles} />}
      <div className="space-y-8"><ProfileDetailsView character={c} planLink={planLink} /></div>
    </section>
  );
}
