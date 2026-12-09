import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GameCard } from "@/components/game/GameCard";
import EntityLink from "@/components/EntityLink";
import { Card, Container, PageHeader, SectionHeading } from "@/components/ui";
import { GearAcquisition } from "@/app/tools/item-compare/gear-acquisition";
import { mageHeadgear, MageHeadgearPicker } from "@/app/tools/item-compare/mage-headgear";
import { armoryCharacterPath, armoryHeadgearPath, armoryOn, classTokenOfName } from "@/lib/armory";
import { trailFor } from "@/lib/breadcrumbs";
import { loadEquippedItems } from "@/lib/equipped-item-tips";
import { loadItemLevels, loadItemTips, loadSiteAssets } from "@/lib/game-assets";
import { itemCategoryOf } from "@/lib/item-categories";
import { withReported } from "@/lib/item-names";
import { itemTooltip } from "@/lib/item-tooltip";
import { shownItemName } from "@/lib/items";
import { loadReportedItemFacts } from "@/lib/rollup-compute";
import { loadShownNames } from "@/lib/shown-item-names";
import { ArmoryCredit, first, NOINDEX, Unreachable } from "../../../parts";
import { loadCharacter } from "../character-data";

// Read the public character on every request. This deeper Armory path is outside the profile's edge cache.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mage headgear", robots: NOINDEX };

type Search = Record<string, string | string[] | undefined>;

export default async function ArmoryHeadgearPage({ params, searchParams }: {
  params: Promise<{ region: string; slug: string }>;
  searchParams: Promise<Search>;
}) {
  if (!armoryOn()) notFound();
  const { region, slug } = await params;
  const character = await loadCharacter(region, slug);
  if (character === null) notFound();
  if (character === "unreachable") return <Container width="reading">
    <PageHeader title="Mage headgear" trail={trailFor("/armory")!} />
    <Unreachable />
    <ArmoryCredit at={null} />
  </Container>;

  const head = character.equipment.find((item) => item.slot === "HEAD");
  if (character.level !== 60 || classTokenOfName(character.class) !== "MAGE" || !head) notFound();
  const search = await searchParams;
  const rawId = first(search.b)?.trim() ?? "";
  const chosenId = /^[1-9]\d{0,8}$/.test(rawId) ? Number(rawId) : null;
  const [shown, assets] = await Promise.all([loadShownNames(), loadSiteAssets()]);
  const [gear, equipped] = await Promise.all([
    mageHeadgear(head.itemId, chosenId, first(search.q)?.trim().slice(0, 60) ?? "", shown, (ids) => loadItemLevels(assets, ids), head.name || `Item ${head.itemId}`),
    loadEquippedItems(assets, [head], undefined, true),
  ]);
  if (!gear) notFound();
  const worn = equipped.tips.get(head.itemId);
  const chosen = gear.chosen;
  const path = armoryHeadgearPath(character.region, character.slug);
  const name = `${character.name} ${character.surname}`;
  let candidate: ReturnType<typeof itemTooltip> | null = null;
  if (chosen) {
    // Only the public, class- and level-compatible selection can cause a candidate tooltip or fact read.
    const files = (await loadItemTips(assets, [chosen.id])).get(chosen.id);
    if (files) {
      const report = await loadReportedItemFacts(chosen.id);
      const tip = report.unreachable ? files : withReported(files, report);
      candidate = itemTooltip({
        id: chosen.id, tip, category: itemCategoryOf(chosen.id),
        name: shownItemName(chosen.id, shown.agreed, shown.matched?.names, tip),
        namesQuality: shown.matched?.names.get(chosen.id)?.quality,
      });
    }
  }

  return <Container width="data">
    <PageHeader title="Mage headgear" lede="Compare the equipped headpiece with an eligible alternative."
      trail={[...trailFor("/armory")!, { name, path: armoryCharacterPath(character.region, character.slug) }, { name: "Mage headgear", path }]} />
    <div className="mb-6 grid items-start gap-4 sm:grid-cols-2">
      <Card className="space-y-2">
        <SectionHeading id="headgear-worn">Equipped</SectionHeading>
        {worn ? <GameCard card={{ title: worn.name, color: worn.color, icon: worn.icon, lines: worn.lines, foot: worn.label }} />
          : <p className="text-sm text-fg-2">{gear.worn.name}. This Armory read has no tooltip for it.</p>}
        <ArmoryCredit at={character.fetchedAt} />
      </Card>
      <Card className="space-y-3">
        <MageHeadgearPicker gear={gear} search={search} path={path} />
        {rawId && !chosen && <p className="text-sm text-fg-2">Choose an eligible Mage headpiece from the results.</p>}
        {chosen && <section className="space-y-2" aria-labelledby="headgear-alternative">
          <SectionHeading as="h3" id="headgear-alternative">Alternative · Everloot</SectionHeading>
          {candidate ? <GameCard card={candidate.card} links={candidate.links} />
            : <p className="text-sm text-fg-2"><EntityLink kind="item" id={chosen.id} name={chosen.name} />. The tooltip is unavailable.</p>}
        </section>}
      </Card>
    </div>
    {chosen && <GearAcquisition itemId={chosen.id} facts={shown.facts} path={path}
      search={{ b: String(chosen.id), q: gear.query || undefined, realm: search.realm, house: search.house }} />}
  </Container>;
}
