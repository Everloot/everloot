import Link from "@/components/Link";
import { Card, SectionHeading } from "@/components/ui";
import { mapHref } from "@/lib/map-view";
import { artisanCooking, COOKING_INGREDIENTS, DIRGE } from "@kb/cooking-training";
import { PROFESSION_TRAINER_SOURCE_URL, type ProfessionRankStop } from "@/lib/profession-guide-data";
import ProfessionItemLink from "./item-link";
import { unnamed } from "@/lib/unnamed";

const relation = "underline decoration-edge underline-offset-4 hover:decoration-fg";

export default function CookingTraining({ rankStops }: { rankStops: readonly ProfessionRankStop[] }) {
  const artisan = artisanCooking(rankStops);
  const expert = rankStops.find(stop => stop.nextRank === "Expert");
  const book = expert?.source;
  if (!artisan || !expert?.nextCap || book?.kind !== "book" || book.itemId !== 16072) return null;
  const { quest } = artisan;
  const dirgeMap = mapHref(DIRGE.position);

  return (
    <section aria-labelledby="training">
      <SectionHeading id="training" action={
        <nav aria-label="Cooking training by faction" className="flex flex-wrap gap-x-4">
          <a href="#training-alliance" className={relation}>Alliance</a>
          <a href="#training-horde" className={relation}>Horde</a>
        </nav>
      }>Artisan Cooking</SectionHeading>
      <Card padding="none">
        <div className="grid divide-y divide-line md:grid-cols-[3fr_2fr] md:divide-x md:divide-y-0">
          <div className="space-y-3 p-4 sm:p-6">
            <p className="max-w-prose text-fg">
              At level {quest.minimumLevel} and {artisan.cap} Cooking, complete{" "}
              <Link href={`/database/quests/${DIRGE.questId}`} className={relation}>{DIRGE.questName}</Link> to raise your cap to {artisan.nextCap}.
            </p>
            <p className="text-sm text-fg-2">
              Both factions turn in the quest to{" "}
              <Link href={`/database/npcs/${DIRGE.npcId}`} className={relation}>{DIRGE.name}</Link> at {DIRGE.location}.
            </p>
            <Link href={dirgeMap} prefetch={false} className="btn gap-2">
              Show on map <span className="font-mono text-fg-2">{DIRGE.position.x}, {DIRGE.position.y}</span>
            </Link>
          </div>
          <div className="p-4 sm:p-6">
            <SectionHeading as="h3" size="data">Bring to Dirge</SectionHeading>
            <ul className="space-y-2 text-sm">
              {quest.requirements.map(({ itemId, count }) => (
                <li key={itemId}><ProfessionItemLink id={itemId} name={COOKING_INGREDIENTS[itemId] ?? unnamed("item", itemId)} count={count} /></li>
              ))}
            </ul>
            <p className="mt-3 text-meta text-fg-2">
              Quest requirements from <a href={PROFESSION_TRAINER_SOURCE_URL} className={relation}>Efficient Games</a> ·{" "}
              <time dateTime={quest.asOf}>{quest.asOf}</time> · build {quest.build}
            </p>
          </div>
        </div>
        <div className="divide-y divide-line border-t border-line">
          <div className="grid gap-3 p-4 sm:grid-cols-[8rem_1fr] sm:p-6">
            <SectionHeading as="h3" size="data" id="training-alliance"><span className="text-faction-alliance">Alliance</span></SectionHeading>
            <div className="space-y-2 text-sm text-fg-2">
              <p>
                From Ironforge, <Link href="/database/npcs/5159" className={relation}>Daryl Riknussun</Link> offers{" "}
                <a href="https://warcraft.wiki.gg/wiki/I_Know_A_Guy..." className={relation}>I Know A Guy...</a>, a lead to{" "}
                <a href="#training" className={relation}>Dirge in Gadgetzan</a>.
              </p>
              <p>
                For Expert Cooking, buy the <ProfessionItemLink id={book.itemId} name="Expert Cookbook" /> from{" "}
                <Link href={mapHref({ mapId: 1440, x: 49.6, y: 67 })} prefetch={false} className={relation}>Shandrina</Link> near Talondeep Path in Ashenvale.
                {" "}Read it at {book.minimumSkill} Cooking for a {expert.nextCap} cap.
              </p>
            </div>
          </div>
          <div className="grid gap-3 p-4 sm:grid-cols-[8rem_1fr] sm:p-6">
            <SectionHeading as="h3" size="data" id="training-horde"><span className="text-faction-horde">Horde</span></SectionHeading>
            <div className="space-y-2 text-sm text-fg-2">
              <p>
                From Orgrimmar, <Link href="/database/npcs/3399" className={relation}>Zamja</Link> offers{" "}
                <a href="https://warcraft.wiki.gg/wiki/To_Gadgetzan_You_Go!" className={relation}>To Gadgetzan You Go!</a>, a lead to{" "}
                <a href="#training" className={relation}>Dirge in Gadgetzan</a>.
              </p>
              <p>
                For Expert Cooking, buy the <ProfessionItemLink id={book.itemId} name="Expert Cookbook" /> from{" "}
                <Link href="/database/npcs/12033" className={relation}>Wulan</Link> in Shadowprey Village, Desolace.
                {" "}Read it at {book.minimumSkill} Cooking for a {expert.nextCap} cap.
              </p>
            </div>
          </div>
        </div>
      </Card>
    </section>
  );
}
